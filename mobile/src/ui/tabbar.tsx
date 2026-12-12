import * as Haptics from 'expo-haptics';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useMemo, useState } from 'react';
import { Animated, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/ui/kit';
import { Tap, useMotionTarget } from '@/ui/motion';
import { ANDROID_TEXT, MAX_FONT_SCALE, useTheme } from '@/ui/theme';

export type TabSpec = {
  name: string;
  label: string;
  icon: IconName;
  iconActive: IconName;
  /** The main action in the middle, drawn as a violet button. */
  accent?: boolean;
};

/** A floating pill tab bar, the same on iPhone and Android. One highlight glides between the icons. */
export function PillTabBar({ state, emitter, navigateToTab, specs, badges = {} }: BottomTabBarProps & { specs: TabSpec[]; badges?: Record<string, number> }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [width, setWidth] = useState(0);
  const tabs = state.routes.flatMap((route, i) => {
    const spec = specs.find((s) => s.name === route.name);
    return spec ? [{ route, spec, focused: state.index === i }] : [];
  });
  const active = tabs.findIndex((tab) => tab.focused);
  const position = useMotionTarget(Math.max(active, 0), 260);
  const opacity = useMotionTarget(active < 0 || tabs[active].spec.accent ? 0 : 1, 150);
  const step = (width - 12) / Math.max(1, tabs.length);
  const translateX = useMemo(() => Animated.multiply(position, step), [position, step]);
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 14, paddingBottom: Math.max(insets.bottom - 6, 10) }}>
      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          height: 68,
          borderRadius: 30,
          paddingHorizontal: 6,
          backgroundColor: t.c.bar,
          shadowColor: '#000000',
          shadowOpacity: t.dark ? 0.35 : 0.1,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 6 },
          elevation: 14,
        }}
      >
        {width > 0 && (
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: 9,
              left: 6 + step / 2 - 28,
              width: 56,
              height: 30,
              borderRadius: 15,
              backgroundColor: t.c.primaryTint,
              opacity,
              transform: [{ translateX }],
            }}
          />
        )}
        {tabs.map(({ route, spec, focused }) => {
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
  if (spec.accent) {
    return (
      <Tap onPress={onPress} scaleTo={0.94} accessibilityRole="button" accessibilityLabel={spec.label} style={{ flex: 1, alignItems: 'center' }}>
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
      scaleTo={0.94}
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={spec.label}
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, height: 60 }}
    >
      <View style={{ width: 56, height: 30, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={focused ? spec.iconActive : spec.icon} size={22} color={color} />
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
            <Text maxFontSizeMultiplier={1} style={[ANDROID_TEXT, { color: '#fff', fontSize: 10, fontFamily: t.font(600) }]}>{badge > 9 ? '9+' : badge}</Text>
          </View>
        ) : null}
      </View>
      <Text numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[ANDROID_TEXT, { fontFamily: t.font(focused ? 800 : 600), fontSize: 11, color }]}>
        {spec.label}
      </Text>
    </Tap>
  );
}
