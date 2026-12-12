/**
 * Motion that fits the phone it runs on. Calm and smooth: things glide into place and settle, nothing bounces.
 *
 * - "full": a soft lift-and-fade as blocks appear, a short cascade for lists, presses that sink and glide back.
 *   Recent iPhones and Android phones with enough memory.
 * - "lite": quick fades without movement or cascades. Budget phones, where every frame counts.
 * - "off": no animation at all, when the user turned on Reduce Motion (on Android: "Remove animations").
 *
 * Everything animates only opacity and transform with the native driver, so it runs on the UI thread and does
 * not stutter when JavaScript is busy loading data.
 */
import * as Device from 'expo-device';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  Pressable,
  AppState,
  useAnimatedValue,
  View,
  type GestureResponderEvent,
  type Insets,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

export type MotionLevel = 'full' | 'lite' | 'off';

function deviceLevel(): MotionLevel {
  if (Platform.OS === 'android') {
    // On Android expo-device takes the year class from Facebook's YearClass table, which ends at 2016, so every
    // phone, this year's too, would count as old and lose its animations. Memory tells a budget phone instead:
    // 2–3 GB phones report under 3.2e9 bytes, 4 GB ones about 3.6e9.
    const memory = Device.totalMemory ?? 8e9;
    return memory < 3.2e9 ? 'lite' : 'full';
  }
  const year = Device.deviceYearClass ?? 2021;
  return year < 2018 ? 'lite' : 'full';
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

/** «Меньше движения» in Settings: the app's own switch, for people who keep the phone's setting off. */
let calm = false;
export function setCalmMotion(v: boolean) {
  if (calm === v) return;
  calm = v;
  emit();
}

export const motionLevel = (): MotionLevel => (reduceMotion || calm ? 'off' : byDevice);

function subscribe(listener: () => void) {
  subs.add(listener);
  return () => {
    subs.delete(listener);
  };
}

export function useMotion(): MotionLevel {
  return useSyncExternalStore(subscribe, motionLevel);
}

const settle = Easing.bezier(0.22, 1, 0.36, 1);
const glide = Easing.bezier(0.2, 0.8, 0.2, 1);

export function transition(value: Animated.Value, toValue: number, duration: number, easing = glide) {
  return Animated.timing(value, { toValue, duration, easing, useNativeDriver: true, isInteraction: false });
}

// Include the stagger in the native timing curve so no JS timer is needed.
function delayed(curve: (t: number) => number, duration: number, offset: number) {
  if (!offset) return curve;
  return (t: number) => curve(Math.max(0, (t * (duration + offset) - offset) / duration));
}

/** Animate changes from the current position. A supplied entrance delay also animates from zero on mount. */
export function useMotionTarget(target: number, duration = 240, entranceDelay?: number) {
  const level = useMotion();
  const initial = entranceDelay !== undefined && level === 'full' ? 0 : target;
  const wait = useRef(entranceDelay ?? 0);
  const value = useAnimatedValue(initial);
  const settled = useRef<number | null>(initial);
  useEffect(() => {
    const offset = wait.current;
    wait.current = 0;
    if (settled.current === target) return;
    if (level !== 'full') {
      settled.current = target;
      value.setValue(target);
      return;
    }
    settled.current = null;
    const animation = transition(value, target, duration + offset, delayed(glide, duration, offset));
    animation.start(({ finished }) => {
      if (finished) settled.current = target;
    });
    return () => animation.stop();
  }, [value, target, duration, level]);
  return value;
}

/** A small accent only when an icon changes state, never when scrolling into view. */
export function SelectionPop({ selected, children }: { selected: boolean; children: ReactNode }) {
  const progress = useMotionTarget(selected ? 1 : 0, 290);
  const scale = useMemo(() => progress.interpolate({
    inputRange: [0, 0.6, 0.8, 1],
    outputRange: [1, 1.08, 1.16, 1],
  }), [progress]);
  return <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>;
}

/** Keep overlays alive through their exit, reversing from the current position if reopened. */
export function usePresence(visible: boolean, enterMs: number, exitMs: number) {
  const level = useMotion();
  const [mounted, setMounted] = useState(visible);
  const value = useAnimatedValue(0);
  useEffect(() => {
    if (level === 'off') {
      value.setValue(visible ? 1 : 0);
      setMounted(visible);
      return;
    }
    if (!visible && !mounted) return;
    if (visible && !mounted) {
      setMounted(true);
      return;
    }
    const duration = visible ? enterMs : exitMs;
    const animation = transition(value, visible ? 1 : 0, level === 'lite' ? 140 : duration, visible ? glide : Easing.in(Easing.quad));
    let active = true;
    animation.start(({ finished }) => {
      if (active && finished && !visible) setMounted(false);
    });
    return () => {
      active = false;
      animation.stop();
    };
  }, [visible, mounted, level, value, enterMs, exitMs]);
  return { mounted: level === 'off' ? visible : mounted, value, level };
}

/** Bake the short stagger into the native easing curve, avoiding a JS timer per row. */
export function useEntrance(index = 0, delay = 0) {
  const level = useMotion();
  const [wait] = useState(() => Math.min(180, Math.max(0, delay + index * 26)));
  const value = useAnimatedValue(level === 'off' ? 1 : 0);
  useEffect(() => {
    if (level === 'off') {
      value.setValue(1);
      return;
    }
    const offset = level === 'full' ? wait : 0;
    const duration = level === 'full' ? 340 : 150;
    const animation = transition(value, 1, duration + offset, delayed(settle, duration, offset));
    animation.start();
    return () => animation.stop();
  }, [value, level, wait]);
  return { value, level };
}

type FadeProps = {
  children: ReactNode;
  index?: number;
  delay?: number;
  lift?: number;
  style?: StyleProp<ViewStyle>;
};

export function FadeIn(props: FadeProps) {
  // Decide once so reordering a list never remounts a row or restarts its entrance.
  const [animate] = useState(() => {
    const level = motionLevel();
    return (props.index ?? 0) < (level === 'full' ? 6 : level === 'lite' ? 2 : 0);
  });
  return animate ? <Entrance {...props} /> : <View style={props.style}>{props.children}</View>;
}

function Entrance({ children, index, delay, lift = 10, style }: FadeProps) {
  const { value, level } = useEntrance(index, delay);
  const translateY = useMemo(() => value.interpolate({ inputRange: [0, 1], outputRange: [lift, 0] }), [value, lift]);
  return (
    <Animated.View style={[style, { opacity: value }, level === 'full' && lift !== 0 && { transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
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
  scaleTo = 0.978,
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
  const feedback = useAnimatedValue(1);
  useEffect(() => {
    if (disabled || level === 'off') feedback.setValue(1);
  }, [disabled, level, feedback]);
  const press = (down: boolean) => {
    if (level === 'off' || disabled) return;
    const pressed = level === 'full' ? scaleTo : 0.76;
    transition(feedback, down ? pressed : 1, down ? 85 : 210, settle).start();
  };
  return (
    <AnimatedPressable
      onPress={disabled ? undefined : onPress}
      onLongPress={onLongPress}
      onPressIn={() => press(true)}
      onPressOut={() => press(false)}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState}
      style={[style, level === 'full' && { transform: [{ scale: feedback }] }, level === 'lite' && !disabled && { opacity: feedback }]}
    >
      {children}
    </AnimatedPressable>
  );
}

// Loading placeholders share one native loop. Release it when the last placeholder
// disappears, and pause it while the app is in the background.
const pulse = new Animated.Value(0);
const pulseOpacity = pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.6, 1, 0.6] });
let placeholders = 0;
let stopPulse: (() => void) | undefined;

export function useSkeletonOpacity() {
  const level = useMotion();
  useEffect(() => {
    if (level !== 'full') return;
    if (++placeholders === 1) {
      const loop = Animated.loop(transition(pulse, 1, 1600, (t) => t - Math.sin(4 * Math.PI * t) / (4 * Math.PI)));
      const sync = (state: string | null) => {
        loop.stop();
        if (state === 'active' || state === null) {
          loop.reset();
          loop.start();
        }
      };
      sync(AppState.currentState ?? null);
      const subscription = AppState.addEventListener('change', sync);
      stopPulse = () => {
        subscription.remove();
        loop.stop();
      };
    }
    return () => {
      if (--placeholders === 0) {
        stopPulse?.();
        stopPulse = undefined;
      }
    };
  }, [level]);
  return level === 'full' ? pulseOpacity : 0.8;
}
