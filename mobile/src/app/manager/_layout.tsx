import { Tabs } from 'expo-router/js-tabs';

import { tr } from '@/i18n';
import { useUnread } from '@/lib/chats';
import { PillTabBar, type TabSpec } from '@/ui/tabbar';
import { useMotion } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

export default function ManagerTabs() {
  const t = useTheme();
  const unread = useUnread();
  const motion = useMotion();
  const specs: TabSpec[] = [
    { name: 'index', label: tr('Пульс'), icon: 'pulse-outline', iconActive: 'pulse' },
    { name: 'week', label: tr('Неделя'), icon: 'stats-chart-outline', iconActive: 'stats-chart' },
    { name: 'chats', label: tr('Консьерж'), icon: 'headset-outline', iconActive: 'headset' },
    { name: 'more', label: tr('Ещё'), icon: 'grid-outline', iconActive: 'grid' },
  ];
  return (
    <Tabs screenOptions={{ headerShown: false, animation: motion === 'off' ? 'none' : 'fade', sceneStyle: { backgroundColor: t.c.bg } }} tabBar={(p) => <PillTabBar {...p} specs={specs} badges={{ chats: unread }} />}>
      <Tabs.Screen name="index" options={{ title: tr('Пульс') }} />
      <Tabs.Screen name="week" options={{ title: tr('Неделя') }} />
      <Tabs.Screen name="chats" options={{ title: tr('Консьерж') }} />
      <Tabs.Screen name="more" options={{ title: tr('Ещё') }} />
    </Tabs>
  );
}
