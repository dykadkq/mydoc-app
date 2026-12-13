import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import type { Child, Visit } from '@/api/types';
import { tr } from '@/i18n';
import { firstName, monthYear } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Card, Chip, Empty, Icon, Screen, Segmented, Skeleton, Txt, type IconName } from '@/ui/kit';
import { FadeIn } from '@/ui/motion';
import { Prescriptions } from '@/ui/prescriptions';
import { SignInCard, useIsGuest } from '@/ui/signin';
import { useTheme } from '@/ui/theme';
import { VisitRow } from '@/ui/visits';
import { FamilyScreening } from '@/ui/screening';

/** Sections MyDoc's API has no methods for: they open screens backed by gateway stubs, marked as such. */
const EXTRA: [IconName, string, string][] = [
  ['flask-outline', 'Анализы', '/labs'],
  ['images-outline', 'Снимки УЗИ', '/documents?kind=us'],
  ['folder-outline', 'Документы', '/documents'],
];

export default function Medcard() {
  const router = useRouter();
  const t = useTheme();
  const { api, session, tick } = useApp();
  // Family mode: «Я» or a relative whose records are open to this account; their cards may be in several clinics.
  const family = useLoad(() => api.get<Child[]>('/patient/children').catch(() => [] as Child[]), [tick]);
  const people = groupPeople((family.data ?? []).filter((c) => c.access === 'confirmed'));
  const [tab, setTab] = useState<'visits' | 'plans'>('visits');
  const [who, setWho] = useState<string | null>(null);
  const person = people.find((x) => x.key === who) ?? null;
  const visits = useLoad(
    async () => {
      if (!person) return api.get<Visit[]>('/patient/visits');
      // A failed clinic request must not look like an empty prescription history.
      const lists = await Promise.all(person.cards.map((c) => api.get<Visit[]>(`/patient/children/${c.clinicId}/${c.id}/visits`)));
      return lists.flat().sort((a, b) => b.date.localeCompare(a.date));
    },
    [tick],
    { focus: true, key: person ? JSON.stringify(person.cards.map((c) => [c.clinicId, c.id])) : 'self' },
  );

  const guest = useIsGuest();
  const groups: { month: string; items: Visit[] }[] = [];
  const conclusions = tab === 'visits' ? visits.data ?? [] : [];
  for (const v of conclusions) {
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
        {person ? person.name : tr('Заключения врачей из всех клиник MyDoc, где у вас есть карточка.')}
      </Txt>
      {people.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 12 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
          <Chip label={tr('Я')} icon="person-outline" selected={!person} onPress={() => setWho(null)} />
          {people.map((x) => (
            <Chip key={x.key} label={firstName(x.name)} selected={person?.key === x.key} onPress={() => setWho(x.key)} />
          ))}
        </ScrollView>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 16 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 10 }}>
        <Card padding={12} style={{ width: 128, backgroundColor: t.c.primary }} onPress={() => router.push('/children')}>
          <Icon name="people-outline" size={24} color="#fff" />
          <Txt v="label" color="#fff" style={{ marginTop: 14 }}>
            {tr('Семья')}
          </Txt>
        </Card>
        {/* These endpoints only return the signed-in patient's own records. */}
        {!person && EXTRA.map(([icon, label, href]) => (
          <Card key={label} padding={12} style={{ width: 128 }} onPress={() => router.push(href as never)}>
            <Icon name={icon} size={24} color={t.c.primaryInk} />
            <Txt v="label" style={{ marginTop: 14 }}>
              {tr(label)}
            </Txt>
          </Card>
        ))}
      </ScrollView>

      <View style={{ marginTop: 18, marginBottom: 10 }}>
        <Segmented<'visits' | 'plans'> value={tab} onChange={setTab} options={[
          { key: 'visits', label: tr('Заключения') },
          { key: 'plans', label: tr('Назначения') },
        ]} />
      </View>
      {!person && tab === 'visits' && <FamilyScreening />}
      <Async
        state={visits}
        skeleton={
          <View style={{ gap: 10 }}>
            <Skeleton height={92} radius={22} />
            <Skeleton height={92} radius={22} />
          </View>
        }
      >
        {(records) =>
          tab === 'plans' ? (
            <Prescriptions visits={records} owner={person?.name ?? session?.name} />
          ) : groups.length ? (
            groups.map((g) => (
              <View key={g.month}>
                <Txt v="small" style={{ marginTop: 6, marginBottom: 8, textTransform: 'capitalize' }}>
                  {g.month}
                </Txt>
                <View style={{ gap: 10, marginBottom: 10 }}>
                  {g.items.map((v, i) => (
                    <FadeIn key={`${v.clinicId}:${v.id}`} index={i}>
                      <VisitRow v={v} owner={person?.name ?? session?.name} />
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

/** One person may have cards in several clinics: an added relative by memberId, a child found by phone by name. */
function groupPeople(list: Child[]): { key: string; name: string; cards: Child[] }[] {
  const out: { key: string; name: string; cards: Child[] }[] = [];
  for (const c of list) {
    const key = c.memberId ? `m${c.memberId}` : `n${c.name}`;
    const g = out.find((x) => x.key === key);
    if (g) g.cards.push(c);
    else out.push({ key, name: c.name, cards: [c] });
  }
  return out;
}
