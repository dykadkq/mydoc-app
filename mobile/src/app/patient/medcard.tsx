import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';

import type { Visit } from '@/api/types';
import { tr } from '@/i18n';
import { monthYear } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Badge, Card, Empty, Icon, Screen, Section, Skeleton, Txt, type IconName } from '@/ui/kit';
import { FadeIn } from '@/ui/motion';
import { SignInCard, useIsGuest } from '@/ui/signin';
import { useTheme } from '@/ui/theme';
import { VisitRow } from '@/ui/visits';

/** What MyDoc's API does not give yet: shown honestly as "soon" instead of being hidden. */
const SOON: [IconName, string][] = [
  ['flask-outline', 'Анализы'],
  ['images-outline', 'Снимки УЗИ'],
  ['folder-outline', 'Документы'],
];

export default function Medcard() {
  const router = useRouter();
  const t = useTheme();
  const { api, session, tick } = useApp();
  const visits = useLoad(() => api.get<Visit[]>('/patient/visits'), [tick], { focus: true });

  const guest = useIsGuest();
  const groups: { month: string; items: Visit[] }[] = [];
  for (const v of visits.data ?? []) {
    const m = monthYear(v.date);
    const g = groups[groups.length - 1];
    if (g && g.month === m) g.items.push(v);
    else groups.push({ month: m, items: [v] });
  }

  if (guest) {
    return (
      <Screen tabs>
        <Txt v="title" style={{ marginTop: 8, marginBottom: 14 }}>
          {tr('Медкарта')}
        </Txt>
        <SignInCard
          icon="document-text-outline"
          title={tr('Ваши заключения врачей')}
          text={tr('Войдите по номеру телефона: покажем заключения из всех клиник MyDoc, где у вас есть карточка.')}
        />
      </Screen>
    );
  }

  return (
    <Screen tabs onRefresh={() => void visits.refresh()} refreshing={visits.refreshing}>
      <Txt v="title" style={{ marginTop: 8 }}>
        {tr('Медкарта')}
      </Txt>
      <Txt v="caption" style={{ marginTop: 4 }}>
        {tr('Заключения врачей из всех клиник MyDoc, где у вас есть карточка.')}
      </Txt>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 16 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 10 }}>
        <Card padding={12} style={{ width: 128, backgroundColor: t.c.primary }} onPress={() => router.push('/children')}>
          <Icon name="people-outline" size={24} color="#fff" />
          <Txt v="label" color="#fff" style={{ marginTop: 14 }}>
            {tr('Медкарты детей')}
          </Txt>
        </Card>
        {SOON.map(([icon, label]) => (
          <Card key={label} padding={12} style={{ width: 128 }}>
            <Icon name={icon} size={24} color={t.c.mist} />
            <Txt v="label" color={t.c.slate} style={{ marginTop: 14 }}>
              {tr(label)}
            </Txt>
            <View style={{ marginTop: 6 }}>
              <Badge label={tr('скоро')} tone="muted" />
            </View>
          </Card>
        ))}
      </ScrollView>

      <Section title={tr('Заключения')} />
      <Async
        state={visits}
        skeleton={
          <View style={{ gap: 10 }}>
            <Skeleton height={92} radius={22} />
            <Skeleton height={92} radius={22} />
          </View>
        }
      >
        {() =>
          groups.length ? (
            groups.map((g) => (
              <View key={g.month}>
                <Txt v="small" style={{ marginTop: 6, marginBottom: 8, textTransform: 'capitalize' }}>
                  {g.month}
                </Txt>
                <View style={{ gap: 10, marginBottom: 10 }}>
                  {g.items.map((v, i) => (
                    <FadeIn key={`${v.clinicId}${v.id}`} index={i}>
                      <VisitRow v={v} owner={session?.name} />
                    </FadeIn>
                  ))}
                </View>
              </View>
            ))
          ) : (
            <Empty icon="document-text-outline" title={tr('Заключений пока нет')} text={tr('После приёма врач заполнит протокол, и он появится здесь.')} />
          )
        }
      </Async>
    </Screen>
  );
}
