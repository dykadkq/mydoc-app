/**
 * Motion that fits the phone it runs on.
 *
 * - "full": springs, a short cascade when a list appears. Recent iPhones and Android phones with enough memory.
 * - "lite": quick fades without movement or cascades. Old or low-memory phones, where every frame counts.
 * - "off": no animation at all, when the user turned on Reduce Motion in the phone's settings.
 *
 * Everything animates only opacity and transform with the native driver, so it runs on the UI thread and does
 * not stutter when JavaScript is busy loading data.
 */
import * as Device from 'expo-device';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  Pressable,
  Text,
  type GestureResponderEvent,
  type Insets,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

export type MotionLevel = 'full' | 'lite' | 'off';

function deviceLevel(): MotionLevel {
  const year = Device.deviceYearClass ?? 2021;
  const memory = Device.totalMemory ?? 8e9;
  if (Platform.OS === 'android' && (memory < 3.5e9 || year < 2019)) return 'lite';
  if (Platform.OS === 'ios' && year < 2018) return 'lite';
  return 'full';
}

const byDevice = deviceLevel();
let reduceMotion = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

AccessibilityInfo.isReduceMotionEnabled()
  .then((v) => {
    reduceMotion = v;
    emit();
  })
  .catch(() => {});
AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => {
  reduceMotion = v;
  emit();
});

export const motionLevel = (): MotionLevel => (reduceMotion ? 'off' : byDevice);

export function useMotion(): MotionLevel {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
    motionLevel,
  );
}

const EASE_OUT = Easing.out(Easing.cubic);

/**
 * Fades a block in when it first appears, with a small lift on capable phones. `index` staggers items of a list;
 * the cascade stops after eight items so long lists do not keep the user waiting.
 */
export function FadeIn({
  children,
  index = 0,
  delay = 0,
  lift = 14,
  style,
}: {
  children: ReactNode;
  index?: number;
  delay?: number;
  lift?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const level = useMotion();
  const v = useRef(new Animated.Value(level === 'off' ? 1 : 0)).current;
  useEffect(() => {
    if (level === 'off') {
      v.setValue(1);
      return;
    }
    const wait = level === 'full' ? delay + Math.min(index, 8) * 45 : Math.min(delay, 80);
    const a = Animated.timing(v, { toValue: 1, duration: level === 'full' ? 380 : 200, delay: wait, easing: EASE_OUT, useNativeDriver: true });
    a.start();
    return () => a.stop();
    // Runs once: the block animates in when it mounts, later re-renders keep it still.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const transform = level === 'full' ? [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [lift, 0] }) }] : [];
  return <Animated.View style={[style, { opacity: v, transform }]}>{children}</Animated.View>;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * A pressable that sinks a little under the finger and springs back. The same props as a Pressable for the cases
 * the app uses; `style` holds the layout and the look of the pressable itself.
 */
export function Tap({
  children,
  onPress,
  onLongPress,
  disabled,
  style,
  scaleTo = 0.97,
  hitSlop,
  accessibilityRole,
  accessibilityLabel,
  accessibilityState,
}: {
  children: ReactNode;
  onPress?: (e: GestureResponderEvent) => void;
  onLongPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  scaleTo?: number;
  hitSlop?: number | Insets;
  accessibilityRole?: 'button' | 'link' | 'tab';
  accessibilityLabel?: string;
  accessibilityState?: { selected?: boolean; disabled?: boolean };
}) {
  const level = useMotion();
  const s = useRef(new Animated.Value(1)).current;
  const to = (value: number) => {
    if (level === 'off') return;
    if (level === 'full') Animated.spring(s, { toValue: value, useNativeDriver: true, speed: 40, bounciness: value === 1 ? 7 : 0 }).start();
    else Animated.timing(s, { toValue: value, duration: 90, useNativeDriver: true }).start();
  };
  return (
    <AnimatedPressable
      onPress={disabled ? undefined : onPress}
      onLongPress={onLongPress}
      onPressIn={() => to(scaleTo)}
      onPressOut={() => to(1)}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState}
      style={[style, { transform: [{ scale: s }] }]}
    >
      {children}
    </AnimatedPressable>
  );
}

/** Animates 0 → `on` (0 or 1) for things that switch, like the active tab or a selected chip. */
export function useSwitch(on: boolean) {
  const level = useMotion();
  const v = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    if (level === 'off') v.setValue(on ? 1 : 0);
    else if (level === 'full') Animated.spring(v, { toValue: on ? 1 : 0, useNativeDriver: true, speed: 18, bounciness: 8 }).start();
    else Animated.timing(v, { toValue: on ? 1 : 0, duration: 150, useNativeDriver: true }).start();
  }, [on, level, v]);
  return v;
}

/** A number that counts up to its value, on capable phones; the others show it at once. */
export function CountUp({ value, format, style }: { value: number; format: (n: number) => string; style?: StyleProp<TextStyle> }) {
  const level = useMotion();
  const [shown, setShown] = useState(level === 'full' ? 0 : value);
  useEffect(() => {
    if (level !== 'full') {
      setShown(value);
      return;
    }
    const v = new Animated.Value(0);
    const id = v.addListener(({ value: n }) => setShown(n));
    Animated.timing(v, { toValue: value, duration: 700, easing: EASE_OUT, useNativeDriver: false }).start(() => setShown(value));
    return () => {
      v.removeListener(id);
      v.stopAnimation();
    };
  }, [value, level]);
  return <Text style={style}>{format(shown)}</Text>;
}
