import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Animated, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tr } from '@/i18n';
import { longDate, shortFio } from '@/lib/format';
import { addVisitToCalendar } from '@/lib/calendar';
import { enableReminders } from '@/lib/reminders';
import { useApp } from '@/state/app';
import { Button, Card, Icon, Txt, useToast } from '@/ui/kit';
import * as Haptics from 'expo-haptics';
import { FadeIn, SETTLE, Tap, useMotion } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

export default function Booked() {
  const p = useLocalSearchParams<{ moved?: string; clinicId: string; doctorId: string; doctorName: string; date: string; time: string; timeTo?: string; branchId: string; branchName?: string; clinicName?: string; services?: string }>();
  const router = useRouter();
  const t = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { prefs, setPrefs } = useApp();
  const motion = useMotion();
  const pop = useRef(new Animated.Value(motion === 'off' ? 1 : 0)).current;

  useEffect(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    if (motion === 'off') return;
    // A gentle pop for the good news: a little give at the end, no rubber-ball bounce.
    if (motion === 'full') Animated.spring(pop, { toValue: 1, stiffness: 180, damping: 17, mass: 1, useNativeDriver: true }).start();
    else Animated.timing(pop, { toValue: 1, duration: 200, easing: SETTLE, useNativeDriver: true }).start();
  }, [pop, motion]);

  const home = () => router.dismissTo('/patient');

  return (
    <View style={{ flex: 1, backgroundColor: t.c.bg, paddingTop: insets.top + 40, paddingHorizontal: 24, paddingBottom: insets.bottom + 16 }}>
      <View style={{ flex: 1, alignItems: 'center' }}>
        <Animated.View
          style={{ width: 96, height: 96, borderRadius: 34, backgroundColor: t.c.emeraldTint, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pop }] }}
        >
          <Icon name="checkmark" size={56} color={t.c.emeraldInk} />
        </Animated.View>
        <Txt v="title" center style={{ marginTop: 22 }}>
          {p.moved ? tr('Запись перенесена') : tr('Вы записаны')}
        </Txt>
        <Txt v="body" center color={t.c.slate} style={{ marginTop: 8 }}>
          {shortFio(p.doctorName)}
        </Txt>
        <FadeIn delay={180} style={{ alignSelf: 'stretch' }}>
        <Card tone="primary" style={{ marginTop: 22, alignSelf: 'stretch', alignItems: 'center' }}>
          <Txt v="heading" color={t.c.primaryInk} center>
            {longDate(p.date)}
          </Txt>
          <Txt v="display" color={t.c.primaryInk} center>
            {p.time}
          </Txt>
          {p.branchName ? (
            <Txt v="caption" color={t.c.primaryInk} center>
              {p.branchName}
            </Txt>
          ) : null}
        </Card>
        </FadeIn>
        <Txt v="small" center style={{ marginTop: 14 }}>
          {prefs.reminders ? tr('Напомним накануне в 19:00 и за 2 часа до приёма.') : tr('Клиника пришлёт подтверждение в WhatsApp.')}
        </Txt>
      </View>
      <View style={{ gap: 12 }}>
        <FadeIn delay={260} style={{ flexDirection: 'row', gap: 10 }}>
          <Action
            icon="calendar-outline"
            label={tr('В календарь')}
            onPress={async () => {
              const r = await addVisitToCalendar({ doctorName: p.doctorName, services: p.services, date: p.date, timeFrom: p.time, timeTo: p.timeTo, place: [p.clinicName, p.branchName].filter(Boolean).join(', ') });
              toast(r === 'added' ? tr('Приём добавлен в календарь') : r === 'denied' ? tr('Разрешите доступ к календарю в настройках телефона') : tr('Не получилось добавить в календарь'), { error: r !== 'added' });
            }}
          />
          <Action
            icon="navigate-outline"
            label={tr('Маршрут')}
            onPress={() => {
              router.dismissTo('/patient');
              router.push({ pathname: '/contacts', params: { clinicId: p.clinicId, branchId: p.branchId } });
            }}
          />
          <Action
            icon="chatbubble-ellipses-outline"
            label={tr('Врачу')}
            onPress={() => {
              router.dismissTo('/patient');
              router.push({ pathname: '/chat', params: { clinicId: p.clinicId, doctorId: p.doctorId } });
            }}
          />
          {!prefs.reminders ? (
            <Action
              icon="alarm-outline"
              label={tr('Напомнить')}
              onPress={async () => {
                if (await enableReminders()) {
                  setPrefs({ reminders: true });
                  toast(tr('Напоминания включены'));
                } else toast(tr('Разрешите уведомления в настройках телефона'), { error: true });
              }}
            />
          ) : null}
        </FadeIn>
        <Button title={tr('На главную')} onPress={home} />
      </View>
    </View>
  );
}

/** A square shortcut under the result: calendar, route, chat, reminder. */
function Action({ icon, label, onPress }: { icon: 'calendar-outline' | 'navigate-outline' | 'chatbubble-ellipses-outline' | 'alarm-outline'; label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Tap onPress={onPress} scaleTo={0.93} accessibilityRole="button" accessibilityLabel={label} style={{ flex: 1, backgroundColor: t.c.surface, borderRadius: 20, paddingVertical: 14, alignItems: 'center', gap: 6 }}>
      <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: t.c.primaryTint, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={20} color={t.c.primaryInk} />
      </View>
      <Txt v="small" color={t.c.graphite} lines={1}>
        {label}
      </Txt>
    </Tap>
  );
}
