import { Tabs } from 'expo-router/js-tabs';

import { tr } from '@/i18n';
import { useUnread } from '@/lib/chats';
import { PillTabBar, type TabSpec } from '@/ui/tabbar';
import { useMotion } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

export default function DoctorTabs() {
  const t = useTheme();
  const unread = useUnread();
  const motion = useMotion();
  const specs: TabSpec[] = [
    { name: 'index', label: tr('Расписание'), icon: 'calendar-outline', iconActive: 'calendar' },
    { name: 'chats', label: tr('Чаты'), icon: 'chatbubbles-outline', iconActive: 'chatbubbles' },
    { name: 'profile', label: tr('Профиль'), icon: 'person-outline', iconActive: 'person' },
  ];
  return (
    <Tabs screenOptions={{ headerShown: false, animation: motion === 'off' ? 'none' : 'fade', sceneStyle: { backgroundColor: t.c.bg } }} tabBar={(p) => <PillTabBar {...p} specs={specs} badges={{ chats: unread }} />}>
      <Tabs.Screen name="index" options={{ title: tr('Расписание') }} />
      <Tabs.Screen name="chats" options={{ title: tr('Чаты') }} />
      <Tabs.Screen name="profile" options={{ title: tr('Профиль') }} />
    </Tabs>
  );
}
