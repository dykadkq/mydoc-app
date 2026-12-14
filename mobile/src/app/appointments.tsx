import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import type { Appointment } from '@/api/types';
import { tr } from '@/i18n';
import { monthYear } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { AppointmentCard, AppointmentSheet } from '@/ui/appointments';
import { Async, Button, Empty, Gap, Screen, Segmented, Txt } from '@/ui/kit';
import { FadeIn } from '@/ui/motion';

export default function Appointments() {
  const params = useLocalSearchParams<{ scope?: string }>();
  const router = useRouter();
  const { api, tick } = useApp();
  const [scope, setScope] = useState<'upcoming' | 'past'>(params.scope === 'past' ? 'past' : 'upcoming');
  const [opened, setOpened] = useState<Appointment | null>(null);
  const list = useLoad(() => api.get<Appointment[]>('/patient/appointments', { scope }), [scope, tick]);

  // Grouped by month: a long history reads like a calendar.
  const groups: { month: string; items: Appointment[] }[] = [];
  for (const a of list.data ?? []) {
    const m = monthYear(a.date);
    const g = groups[groups.length - 1];
    if (g && g.month === m) g.items.push(a);
    else groups.push({ month: m, items: [a] });
  }

  return (
    <Screen title={tr('Мои записи')} back onRefresh={() => void list.refresh()} refreshing={list.refreshing}>
      <Segmented
        options={[
          { key: 'upcoming', label: tr('Предстоящие') },
          { key: 'past', label: tr('История') },
        ]}
        value={scope}
        onChange={setScope}
      />
      <Gap h={8} />
      <Async state={list}>
        {() =>
          groups.length ? (
            groups.map((g) => (
              <View key={g.month}>
                <Txt v="small" style={{ marginTop: 18, marginBottom: 8, textTransform: 'capitalize' }}>
                  {g.month}
                </Txt>
                <View style={{ gap: 10 }}>
                  {g.items.map((a, i) => (
                    <FadeIn key={`${a.clinicId}${a.id}`} index={i}>
                      <AppointmentCard a={a} onPress={() => setOpened(a)} />
                    </FadeIn>
                  ))}
                </View>
              </View>
            ))
          ) : (
            <View style={{ gap: 10 }}>
              <Empty
                icon="calendar-outline"
                title={scope === 'upcoming' ? tr('Предстоящих записей нет') : tr('Истории пока нет')}
                text={scope === 'upcoming' ? tr('Выберите врача и удобное время — или посмотрите прошлые приёмы и заключения.') : undefined}
                action={scope === 'upcoming' ? { title: tr('Записаться'), onPress: () => router.push('/patient/book') } : undefined}
              />
              {scope === 'upcoming' ? (
                <>
                  <Button variant="tint" size="md" icon="time-outline" title={tr('Открыть историю приёмов')} onPress={() => setScope('past')} />
                  <Button variant="ghost" size="md" icon="document-text-outline" title={tr('Заключения и PDF')} onPress={() => router.push('/patient/medcard')} />
                </>
              ) : null}
            </View>
          )
        }
      </Async>
      <AppointmentSheet a={opened} onClose={() => setOpened(null)} onChanged={() => void list.reload()} />
    </Screen>
  );
}
