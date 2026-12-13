import { isRunningInExpoGo } from 'expo';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, useAnimatedValue, View } from 'react-native';

import { BrandMark } from '@/ui/brand';
import { transition, useMotion } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

// Let the native splash hand off to the matching vector mark without a second fade.
if (!isRunningInExpoGo()) SplashScreen.setOptions({ duration: 0 });
// The native splash stays until this intro has drawn its first frame under it. Left to expo-router, Android hides
// it only once the app is loaded, which is the moment the animation starts: most of it played behind the splash.
void SplashScreen.preventAutoHideAsync().catch(() => {});
/** Android removes its splash view a frame or two after hide(): start a beat later so the first frames are seen. */
const HANDOFF_MS = Platform.OS === 'android' ? 160 : 0;

// The artwork in the 168 pt adaptive icon includes launcher padding.
const SIZE = 116;
const WAVE_SIZE = 32;

export function LaunchIntro({ ready, calm, onFinish }: { ready: boolean; calm: boolean; onFinish: () => void }) {
  const t = useTheme();
  const motion = useMotion();
  const level = calm ? 'off' : motion;
  const progress = useAnimatedValue(0);
  // True once the native splash is gone and this screen is what the person sees.
  const [visible, setVisible] = useState(false);
  const handedOff = useRef(false);
  const handOff = useCallback(() => {
    if (handedOff.current) return;
    handedOff.current = true;
    SplashScreen.hide();
    setTimeout(() => setVisible(true), HANDOFF_MS);
  }, []);

  // Never leave the app behind the native splash, whatever happens to the first layout.
  useEffect(() => {
    const safety = setTimeout(handOff, 3000);
    return () => clearTimeout(safety);
  }, [handOff]);

  useEffect(() => {
    if (!ready || !visible) return;
    if (level === 'off') {
      onFinish();
      return;
    }
    const animation = transition(progress, 1, level === 'full' ? 780 : 160, Easing.linear);
    animation.start(({ finished }) => {
      if (finished) onFinish();
    });
    return () => animation.stop();
  }, [ready, visible, level, progress, onFinish]);

  const curve = (inputRange: number[], outputRange: number[]) =>
    progress.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
  const full = level === 'full';
  const opacity = full ? curve([0.72, 0.79, 0.93, 1], [1, 0.9, 0.1, 0]) : curve([0, 1], [1, 0]);
  // The mark and name settle together, then clear the centre before the screen fades in.
  const logoOpacity = curve([0.62, 0.68, 0.77, 0.82], [1, 0.86, 0.12, 0]);
  const lift = curve([0, 0.07, 0.18, 0.3, 0.4, 0.5, 0.66, 0.82], [0, -1, -8, -19, -23, -24, -24, -29]);
  const pulse = curve([0, 0.07, 0.15, 0.21, 0.29, 0.4, 0.5], [1, 1.012, 1.066, 1.08, 1.054, 1.01, 1]);

  return (
    <Animated.View onLayout={handOff} style={[StyleSheet.absoluteFill, { backgroundColor: t.c.primary, opacity }]}>
      <StatusBar style="light" />
      <Pressable
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        onPress={ready ? onFinish : undefined}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
      >
        <Animated.View style={full ? { opacity: logoOpacity, transform: [{ translateY: lift }] } : undefined}>
          <Animated.View style={full ? { transform: [{ scale: pulse }] } : undefined}>
            {full && ready && (
              <Animated.View
                style={{
                  position: 'absolute', alignSelf: 'center', top: SIZE * 0.27 - WAVE_SIZE / 2,
                  width: WAVE_SIZE, height: WAVE_SIZE, borderRadius: WAVE_SIZE / 2,
                  backgroundColor: `${t.c.coral}33`, borderWidth: 1, borderColor: t.c.coral,
                  opacity: curve([0.1, 0.19, 0.31, 0.46, 0.58], [0, 0.85, 0.48, 0.13, 0]),
                  transform: [{ scale: curve([0.1, 0.23, 0.38, 0.58], [0.65, 1.24, 1.75, 2.06]) }],
                }}
              />
            )}
            <BrandMark size={SIZE} onTile={false} letterColor="#FFFFFF" />
          </Animated.View>
          {full && ready && (
            <View style={{ position: 'absolute', top: SIZE - 17, width: 200, alignSelf: 'center', overflow: 'hidden' }}>
              <Animated.Text
                allowFontScaling={false}
                style={{
                  fontFamily: t.font(800), color: '#FFFFFF', fontSize: 34, lineHeight: 46, letterSpacing: -1.1, textAlign: 'center',
                  opacity: curve([0.15, 0.25, 0.38], [0, 0.68, 1]),
                  transform: [{ translateY: curve([0.15, 0.22, 0.3, 0.4, 0.5], [32, 18, 7, 1.5, 0]) }],
                }}
              >
                MyDoc
              </Animated.Text>
            </View>
          )}
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}
