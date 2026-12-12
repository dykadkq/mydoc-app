import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { AppointmentSheet } from '@/ui/appointments';

import type { Appointment, NewsItem, Visit, WaitEntry } from '@/api/types';
import { tr } from '@/i18n';
import { dayMonth, daysBetween, relativeDay, shortFio, todayYmd } from '@/lib/format';
import { stash } from '@/lib/stash';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Card, Empty, Icon, Row, Screen, Section, Txt, type IconName } from '@/ui/kit';
import { FadeIn } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

type Notice = { key: string; icon: IconName; tone: 'primary' | 'emerald' | 'coral' | 'amber'; title: string; text: string; onPress?: () => void };

/** Everything that needs attention, gathered from the visits, the waiting list, conclusions and clinic news. */
export default function Notifications() {
  const params = useLocalSearchParams<{ news?: string }>();
  const router = useRouter();
  const t = useTheme();
  const { api, session } = useApp();
  const [opened, setOpened] = useState<Appointment | null>(null);

  const data = useLoad(async () => {
    const [upcoming, past, waits, visits, news] = await Promise.all([
      api.get<Appointment[]>('/patient/appointments', { scope: 'upcoming' }).catch(() => [] as Appointment[]),
      api.get<Appointment[]>('/patient/appointments', { scope: 'past' }).catch(() => [] as Appointment[]),
      api.get<WaitEntry[]>('/patient/waitlist').catch(() => [] as WaitEntry[]),
      api.get<Visit[]>('/patient/visits').catch(() => [] as Visit[]),
      api.get<NewsItem[]>('/patient/news').catch(() => [] as NewsItem[]),
    ]);
    const today = todayYmd();
    const out: Notice[] = [];
    for (const a of upcoming.filter(x => x.delayMinutes && !x.outage)) {
      out.push({
        key: `delay:${a.clinicId}:${a.id}`, icon: 'time', tone: 'amber',
        title: tr('Задержка {0} мин', a.delayMinutes!),
        text: `${shortFio(a.doctorName)} · ${relativeDay(a.date)}, ${a.timeFrom} · ${a.branchName}`,
        onPress: () => setOpened(a),
      });
    }
    for (const a of upcoming.filter((x) => x.outage)) {
      out.push({
        key: `o${a.clinicId}${a.id}`,
        icon: 'construct-outline',
        tone: 'coral',
        title: tr('{0} не работает до {1}', tr(a.outage!.equipment), dayMonth(a.outage!.dateTo)),
        text: [relativeDay(a.date), a.timeFrom, a.canChange ? tr('Варианты переноса') : tr('Позвонить в клинику')].join(' · '),
        onPress: () => setOpened(a),
      });
    }
    for (const a of upcoming.filter((x) => daysBetween(today, x.date) <= 1)) {
      out.push({
        key: `a${a.clinicId}${a.id}`,
        icon: 'calendar',
        tone: 'primary',
        title: tr('{0} в {1} приём', relativeDay(a.date), a.timeFrom),
        text: `${shortFio(a.doctorName)} · ${a.branchName}`,
        onPress: () => router.push('/appointments'),
      });
    }
    for (const w of waits.filter((x) => x.status === 'offered' && x.times.length)) {
      out.push({
        key: `w${w.id}`,
        icon: 'sparkles',
        tone: 'emerald',
        title: tr('Освободилось время'),
        text: tr('{0}, {1}: {2}. Запишитесь, пока окно свободно.', shortFio(w.doctorName), relativeDay(w.date).toLowerCase(), w.times.slice(0, 3).join(', ')),
        onPress: () => router.push('/patient'),
      });
    }
    for (const v of visits.filter((x) => daysBetween(x.date, today) <= 7)) {
      out.push({
        key: `v${v.clinicId}${v.id}`,
        icon: 'document-text',
        tone: 'primary',
        title: tr('Заключение готово'),
        text: tr('{0}, {1}. Его можно открыть и отправить PDF-файлом.', shortFio(v.doctorName), relativeDay(v.date).toLowerCase()),
        onPress: () => router.push({ pathname: '/visit', params: { key: stash({ v, owner: session?.name }) } }),
      });
    }
    const toRate = past.find((a) => a.canReview && !a.review && a.status === 'arrived');
    if (toRate) {
      out.push({
        key: `r${toRate.id}`,
        icon: 'star',
        tone: 'amber',
        title: tr('Как прошёл приём?'),
        text: `${shortFio(toRate.doctorName)}, ${relativeDay(toRate.date).toLowerCase()}`,
        onPress: () => router.push({ pathname: '/review', params: { clinicId: toRate.clinicId, id: String(toRate.id), doctorName: toRate.doctorName, date: toRate.date } }),
      });
    }
    return { out, news };
  }, [], { focus: true });

  const tone = (k: Notice['tone']): [string, string] =>
    k === 'emerald' ? [t.c.emeraldTint, t.c.emeraldInk] : k === 'coral' ? [t.c.coralTint, t.c.coralInk] : k === 'amber' ? [t.c.amberTint, t.c.amberInk] : [t.c.primaryTint, t.c.primaryInk];

  return (
    <Screen title={tr('Уведомления')} back onRefresh={() => void data.refresh()} refreshing={data.refreshing}>
      <Async state={data}>
        {({ out, news }) => (
          <>
            {out.length ? (
              <View style={{ gap: 10 }}>
                {out.map((n, i) => {
                  const [bg, fg] = tone(n.tone);
                  return (
                    <FadeIn key={n.key} index={i}>
                    <Card onPress={n.onPress} padding={14}>
                      <Row gap={12} align="flex-start">
                        <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
                          <Icon name={n.icon} size={20} color={fg} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Txt v="bodyStrong">{n.title}</Txt>
                          <Txt v="caption">{n.text}</Txt>
                        </View>
                      </Row>
                    </Card>
                    </FadeIn>
                  );
                })}
              </View>
            ) : (
              <Empty icon="notifications-outline" title={tr('Новых уведомлений нет')} text={tr('Здесь появятся приёмы на сегодня и завтра, готовые заключения и освободившееся время.')} />
            )}
            {news.length ? (
              <>
                <Section title={tr('Новости клиник')} />
                <View style={{ gap: 10 }}>
                  {news.map((n) => (
                    <Card key={n.id} padding={16} style={params.news === n.id ? { borderWidth: 1.6, borderColor: t.c.primary } : undefined}>
                      <Txt v="small">
                        {n.clinicName} · {relativeDay(n.date.slice(0, 10))}
                      </Txt>
                      <Txt v="bodyStrong" style={{ marginTop: 4 }}>
                        {n.title}
                      </Txt>
                      <Txt v="body" color={t.c.slate} style={{ marginTop: 4 }}>
                        {n.body}
                      </Txt>
                    </Card>
                  ))}
                </View>
              </>
            ) : null}
          </>
        )}
      </Async>
      <AppointmentSheet a={opened} onClose={() => setOpened(null)} onChanged={() => void data.reload()} />
    </Screen>
  );
}
