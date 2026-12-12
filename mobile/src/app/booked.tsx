import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Animated, Easing, useAnimatedValue, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tr } from '@/i18n';
import { longDate, shortFio } from '@/lib/format';
import { addVisitToCalendar } from '@/lib/calendar';
import { enableReminders } from '@/lib/reminders';
import { useApp } from '@/state/app';
import { Button, Card, Icon, Txt, useToast } from '@/ui/kit';
import * as Haptics from 'expo-haptics';
import { FadeIn, Tap, transition, useMotion } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

export default function Booked() {
  const p = useLocalSearchParams<{ moved?: string; clinicId: string; doctorId: string; doctorName: string; date: string; time: string; timeTo?: string; branchId: string; branchName?: string; clinicName?: string; services?: string }>();
  const router = useRouter();
  const t = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { prefs, setPrefs } = useApp();

  useEffect(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, []);

  const home = () => router.dismissTo('/patient');

  return (
    <View style={{ flex: 1, backgroundColor: t.c.bg, paddingTop: insets.top + 40, paddingHorizontal: 24, paddingBottom: insets.bottom + 16 }}>
      <View style={{ flex: 1, alignItems: 'center' }}>
        <BookingCheck />
        <Txt v="title" center style={{ marginTop: 22 }}>
          {p.moved ? tr('Запись перенесена') : tr('Вы записаны')}
        </Txt>
        <Txt v="body" center color={t.c.slate} style={{ marginTop: 8 }}>
          {shortFio(p.doctorName)}
        </Txt>
        <FadeIn delay={70} style={{ alignSelf: 'stretch' }}>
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
        <FadeIn delay={125} style={{ flexDirection: 'row', gap: 10 }}>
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

/** One native timeline draws both strokes, then releases a single soft ring. */
function BookingCheck() {
  const t = useTheme();
  const level = useMotion();
  const progress = useAnimatedValue(level === 'full' ? 0 : 1);
  useEffect(() => {
    if (level !== 'full') {
      progress.setValue(1);
      return;
    }
    const animation = transition(progress, 1, 820, Easing.linear);
    animation.start();
    return () => animation.stop();
  }, [level, progress]);

  const segment = (inputRange: number[], outputRange: number[]) =>
    progress.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
  const stroke = { height: 6, borderRadius: 3, backgroundColor: t.c.emeraldInk };
  return (
    <View accessible={false} style={{ width: 96, height: 96 }}>
      {level === 'full' && (
        <Animated.View
          style={{
            position: 'absolute', width: 96, height: 96, borderRadius: 34,
            borderWidth: 2, borderColor: t.c.emeraldInk,
            opacity: segment([0.55, 0.68, 1], [0, 0.3, 0]),
            transform: [{ scale: segment([0.55, 0.8, 1], [0.96, 1.22, 1.3]) }],
          }}
        />
      )}
      <Animated.View
        style={{
          flex: 1, backgroundColor: t.c.emeraldTint, borderRadius: 34,
          opacity: segment([0, 0.18], [0, 1]),
          transform: [{ scale: segment([0, 0.15, 0.3], [0.84, 0.98, 1]) }],
        }}
      >
        {/* Slide rounded strokes through fixed clips so their tips stay round as they grow. */}
        <View style={{ position: 'absolute', left: 22, top: 51, width: 26, overflow: 'hidden', transform: [{ rotate: '45deg' }] }}>
          <Animated.View style={[stroke, { transform: [{ translateX: segment([0.2, 0.36], [-26, 0]) }] }]} />
        </View>
        <View style={{ position: 'absolute', left: 33.5, top: 45, width: 44, overflow: 'hidden', transform: [{ rotate: '-45deg' }] }}>
          <Animated.View style={[stroke, { transform: [{ translateX: segment([0.35, 0.55, 0.65], [-44, -6, 0]) }] }]} />
        </View>
      </Animated.View>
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
