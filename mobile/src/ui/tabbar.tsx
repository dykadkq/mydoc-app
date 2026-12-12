import * as Haptics from 'expo-haptics';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Animated, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/ui/kit';
import { Tap, useSwitch } from '@/ui/motion';
import { ANDROID_TEXT, MAX_FONT_SCALE, useTheme } from '@/ui/theme';

export type TabSpec = {
  name: string;
  label: string;
  icon: IconName;
  iconActive: IconName;
  /** The main action in the middle, drawn as a violet button. */
  accent?: boolean;
};

/** A floating pill tab bar, the same on iPhone and Android. The active tab gets a soft pill that springs in. */
export function PillTabBar({ state, emitter, navigateToTab, specs, badges = {} }: BottomTabBarProps & { specs: TabSpec[]; badges?: Record<string, number> }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 14, paddingBottom: Math.max(insets.bottom - 6, 10) }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          height: 68,
          borderRadius: 30,
          paddingHorizontal: 6,
          backgroundColor: t.c.bar,
          shadowColor: '#2B2660',
          shadowOpacity: t.dark ? 0.5 : 0.14,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 6 },
          elevation: 14,
        }}
      >
        {state.routes.map((route, i) => {
          const spec = specs.find((s) => s.name === route.name);
          if (!spec) return null;
          const focused = state.index === i;
          const onPress = () => {
            const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !e.defaultPrevented) {
              void Haptics.selectionAsync().catch(() => {});
              navigateToTab(route.key);
            }
          };
          return <TabItem key={route.key} spec={spec} focused={focused} badge={badges[route.name] ?? 0} onPress={onPress} />;
        })}
      </View>
    </View>
  );
}

function TabItem({ spec, focused, badge, onPress }: { spec: TabSpec; focused: boolean; badge: number; onPress: () => void }) {
  const t = useTheme();
  const v = useSwitch(focused);
  if (spec.accent) {
    return (
      <Tap onPress={onPress} scaleTo={0.9} accessibilityRole="button" accessibilityLabel={spec.label} style={{ flex: 1, alignItems: 'center' }}>
        <View style={{ width: 54, height: 54, borderRadius: 20, backgroundColor: focused ? t.c.primaryDeep : t.c.primary, alignItems: 'center', justifyContent: 'center', marginTop: -2 }}>
          <Icon name={spec.icon} size={28} color="#FFFFFF" />
        </View>
      </Tap>
    );
  }
  const color = focused ? t.c.primaryInk : t.c.mist;
  return (
    <Tap
      onPress={onPress}
      scaleTo={0.9}
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={spec.label}
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, height: 60 }}
    >
      <View style={{ width: 56, height: 30, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            width: 56,
            height: 30,
            borderRadius: 15,
            backgroundColor: t.c.primaryTint,
            opacity: v,
            transform: [{ scaleX: v.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }],
          }}
        />
        <Animated.View style={{ transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }] }}>
          <Icon name={focused ? spec.iconActive : spec.icon} size={22} color={color} />
        </Animated.View>
        {badge ? (
          <View
            style={{
              position: 'absolute',
              top: -3,
              right: 6,
              minWidth: 17,
              height: 17,
              borderRadius: 9,
              paddingHorizontal: 4,
              backgroundColor: t.c.coral,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text maxFontSizeMultiplier={1} style={[ANDROID_TEXT, { color: '#fff', fontSize: 10, fontFamily: t.font(800) }]}>{badge > 9 ? '9+' : badge}</Text>
          </View>
        ) : null}
      </View>
      <Text numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[ANDROID_TEXT, { fontFamily: t.font(focused ? 800 : 600), fontSize: 11, color }]}>
        {spec.label}
      </Text>
    </Tap>
  );
}
