import { Tabs } from 'expo-router/js-tabs';

import { tr } from '@/i18n';
import { useUnread } from '@/lib/chats';
import { PillTabBar, type TabSpec } from '@/ui/tabbar';
import { useMotion } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

export default function PatientTabs() {
  const t = useTheme();
  const unread = useUnread();
  const motion = useMotion();
  const specs: TabSpec[] = [
    { name: 'index', label: tr('Главная'), icon: 'home-outline', iconActive: 'home' },
    { name: 'chats', label: tr('Чаты'), icon: 'chatbubbles-outline', iconActive: 'chatbubbles' },
    { name: 'book', label: tr('Записаться'), icon: 'add', iconActive: 'add', accent: true },
    { name: 'medcard', label: tr('Медкарта'), icon: 'folder-open-outline', iconActive: 'folder-open' },
    { name: 'profile', label: tr('Профиль'), icon: 'person-outline', iconActive: 'person' },
  ];
  return (
    <Tabs
      screenOptions={{ headerShown: false, animation: motion === 'off' ? 'none' : 'fade', sceneStyle: { backgroundColor: t.c.bg } }}
      tabBar={(p) => <PillTabBar {...p} specs={specs} badges={{ chats: unread }} />}
    >
      <Tabs.Screen name="index" options={{ title: tr('Главная') }} />
      <Tabs.Screen name="chats" options={{ title: tr('Чаты') }} />
      <Tabs.Screen name="book" options={{ title: tr('Записаться') }} />
      <Tabs.Screen name="medcard" options={{ title: tr('Медкарта') }} />
      <Tabs.Screen name="profile" options={{ title: tr('Профиль') }} />
    </Tabs>
  );
}
