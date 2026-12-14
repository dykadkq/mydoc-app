import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { errorText } from '@/api/client';
import type { Appointment, Branch, ClinicRef, FollowUp, NewsItem, Visit, WaitEntry } from '@/api/types';
import { tr } from '@/i18n';
import { daysBetween, firstName, greeting, relativeDay, shortFio, todayYmd } from '@/lib/format';
import { getBranches, getClinics } from '@/lib/catalog';
import { scheduleReminders } from '@/lib/reminders';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { AppointmentCard, AppointmentSheet } from '@/ui/appointments';
import { Async, Avatar, Button, Card, Empty, Gap, Icon, IconButton, Row, Screen, Section, Skeleton, Txt, useToast, type IconName } from '@/ui/kit';
import { ClinicCard } from '@/ui/clinic';
import { FollowUpCard, WaitCard } from '@/ui/offers';
import { ScreeningInvites } from '@/ui/screening';
import { RouteSheet } from '@/ui/route';
import { VisitRow } from '@/ui/visits';
import { FadeIn } from '@/ui/motion';
import { SIGN_IN_HREF, SignInCard, useIsGuest } from '@/ui/signin';
import { avatarKey, useAvatar } from '@/lib/avatar';
import { useTheme } from '@/ui/theme';

type Main = { upcoming: Appointment[]; follow: FollowUp[]; waits: WaitEntry[] };
type Extra = { past: Appointment[]; visits: Visit[]; news: NewsItem[] };

export default function Home() {
  const router = useRouter();
  const t = useTheme();
  const toast = useToast();
  const { api, session, tick, prefs } = useApp();
  const photo = useAvatar(avatarKey(session));
  const guest = useIsGuest();
  const [opened, setOpened] = useState<Appointment | null>(null);
  const [routeTo, setRouteTo] = useState<{ clinic: ClinicRef; branch: Branch } | null>(null);

  const main = useLoad<Main>(
    async () => {
      const [upcoming, follow, waits] = await Promise.all([
        api.get<Appointment[]>('/patient/appointments', { scope: 'upcoming' }),
        api.get<FollowUp[]>('/patient/followups').catch(() => [] as FollowUp[]),
        api.get<WaitEntry[]>('/patient/waitlist').catch(() => [] as WaitEntry[]),
      ]);
      if (prefs.reminders) void scheduleReminders(upcoming);
      return { upcoming, follow, waits };
    },
    [tick],
    { focus: true },
  );

  const extra = useLoad<Extra>(
    async () => {
      const [past, visits, news] = await Promise.all([
        api.get<Appointment[]>('/patient/appointments', { scope: 'past' }).catch(() => [] as Appointment[]),
        api.get<Visit[]>('/patient/visits').catch(() => [] as Visit[]),
        api.get<NewsItem[]>('/patient/news').catch(() => [] as NewsItem[]),
      ]);
      return { past, visits, news };
    },
    [tick],
    { focus: true },
  );

  const next = main.data?.upcoming[0];
  const home = useLoad<{ clinic: ClinicRef; branch: Branch } | null>(
    async () => {
      const clinics = await getClinics(api);
      const clinic = clinics.find((c) => c.id === next?.clinicId) ?? clinics.find((c) => c.hasCard) ?? clinics[0];
      if (!clinic) return null;
      const branches = await getBranches(api, clinic.id);
      const branch = branches.find((b) => b.id === next?.branchId) ?? branches.find((b) => b.address) ?? branches[0];
      return branch ? { clinic, branch } : null;
    },
    [next?.clinicId, next?.branchId],
  );

  const name = firstName(session?.name ?? '');
  const toRate = extra.data?.past.find((a) => a.canReview && !a.review && a.status === 'arrived');
  const visited = (extra.data?.past ?? []).filter((a) => a.status !== 'cancelled').slice(0, 4);
  const conclusions = (extra.data?.visits ?? []).slice(0, 3);
  const hasHistory = visited.length > 0 || conclusions.length > 0;
  const notices =
    (main.data?.upcoming.filter((a) => daysBetween(todayYmd(), a.date) <= 1).length ?? 0) +
    (main.data?.waits.filter((w) => w.status === 'offered' && w.times.length).length ?? 0) +
    (toRate ? 1 : 0);

  const leave = async (w: WaitEntry) => {
    try {
      await api.delete(`/patient/waitlist/${w.id}`);
      toast(tr('Вы вышли из листа ожидания'));
      await main.reload();
    } catch (e) {
      toast(errorText(e), { error: true });
    }
  };

  const refresh = () => {
    void main.refresh();
    void extra.reload();
  };

  return (
    <Screen tabs onRefresh={refresh} refreshing={main.refreshing}>
      <FadeIn>
      <Row gap={12} style={{ marginTop: 6 }}>
        <Pressable onPress={() => router.push('/patient/profile')} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
          <Avatar key={photo ?? 'none'} name={session?.name ?? '?'} photo={photo} size={44} radius={15} />
          <View style={{ flex: 1 }}>
            <Txt v="caption">{greeting()}</Txt>
            <Row gap={4}>
              <Txt v="heading" lines={1} style={{ fontSize: 20 }}>
                {guest ? tr('Добро пожаловать') : name}
              </Txt>
              <Icon name="chevron-forward" size={18} color={t.c.mist} />
            </Row>
          </View>
        </Pressable>
        {guest ? (
          <IconButton icon="log-in-outline" label={tr('Войти в кабинет')} onPress={() => router.push(SIGN_IN_HREF)} />
        ) : (
          <IconButton icon="notifications-outline" badge={notices} label={tr('Уведомления')} onPress={() => router.push('/notifications')} />
        )}
      </Row>
      </FadeIn>

      <FadeIn index={1}>
      <Pressable
        onPress={() => router.push({ pathname: '/patient/book', params: { focus: '1' } })}
        style={{ marginTop: 18, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: t.c.surface, borderRadius: 18, paddingHorizontal: 16, height: 52 }}
      >
        <Icon name="search" size={20} color={t.c.mist} />
        <Txt v="body" color={t.c.mist}>
          {tr('Поиск врача или услуги')}
        </Txt>
      </Pressable>
      </FadeIn>

      <FadeIn index={2}>
        <Stories news={extra.data?.news ?? []} />
      </FadeIn>

      <FadeIn index={3}>
        <Button title={tr('Записаться к врачу')} icon="add-circle-outline" onPress={() => router.push('/patient/book')} style={{ marginTop: 18 }} />
      </FadeIn>

      {guest ? (
        <FadeIn index={4}>
          <SignInCard
            icon="calendar-outline"
            title={tr('Ваши записи к врачу')}
            text={tr('Войдите по номеру телефона, и здесь появятся ваши записи из клиник MyDoc.')}
            style={{ marginTop: 20 }}
          />
        </FadeIn>
      ) : (
      <Async state={main} compact skeleton={<Skeleton height={140} radius={22} style={{ marginTop: 20 }} />}>
        {(d) => (
          <>
            {d.waits
              .filter((w) => w.status === 'offered' && w.times.length)
              .map((w, i) => (
                <FadeIn key={w.id} index={i} style={{ marginTop: 14 }}>
                  <WaitCard w={w} onLeave={() => leave(w)} />
                </FadeIn>
              ))}
            <ScreeningInvites />
            {d.follow.map((f, i) => (
              <FadeIn key={f.id} index={i + 1} style={{ marginTop: 14 }}>
                <FollowUpCard f={f} />
              </FadeIn>
            ))}

            <Section
              title={tr('Ближайшие записи')}
              action={d.upcoming.length > 2 ? tr('Все ({0})', d.upcoming.length) : d.upcoming.length ? tr('Все') : undefined}
              onAction={() => router.push('/appointments')}
            />
            {d.upcoming.length ? (
              <View style={{ gap: 10 }}>
                {d.upcoming.slice(0, 2).map((a, i) => (
                  <FadeIn key={`${a.clinicId}${a.id}`} index={i + 2}>
                    <AppointmentCard a={a} nearest={i === 0} onPress={() => setOpened(a)} />
                  </FadeIn>
                ))}
              </View>
            ) : hasHistory ? (
              <Card padding={14}>
                <Row gap={12}>
                  <Icon name="calendar-outline" size={20} color={t.c.mist} />
                  <Txt v="caption" style={{ flex: 1 }}>
                    {tr('Предстоящих записей нет. Ниже — ваши визиты и заключения.')}
                  </Txt>
                </Row>
              </Card>
            ) : (
              <Card>
                <Empty icon="calendar-outline" title={tr('Предстоящих записей нет')} text={tr('Выберите врача и удобное время: свободные окна видно сразу.')} action={{ title: tr('Записаться'), onPress: () => router.push('/patient/book') }} />
              </Card>
            )}

            {!d.upcoming.length && conclusions.length ? (
              <>
                <Section title={tr('Заключения врачей')} action={tr('Медкарта')} onAction={() => router.push('/patient/medcard')} />
                <View style={{ gap: 10 }}>
                  {conclusions.map((v) => (
                    <VisitRow key={`${v.clinicId}:${v.id}`} v={v} owner={session?.name} />
                  ))}
                </View>
              </>
            ) : null}

            {!d.upcoming.length && visited.length ? (
              <>
                <Section title={tr('Прошлые приёмы')} action={tr('Смотреть все')} onAction={() => router.push({ pathname: '/appointments', params: { scope: 'past' } })} />
                <Card padding={6}>
                  {visited.map((a, i) => (
                    <Pressable
                      key={`${a.clinicId}${a.id}`}
                      onPress={() => setOpened(a)}
                      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, opacity: pressed ? 0.7 : 1, borderTopWidth: i ? 1 : 0, borderTopColor: t.c.line })}
                    >
                      <Avatar name={a.doctorName} photo={a.doctorPhoto} size={42} radius={14} />
                      <View style={{ flex: 1 }}>
                        <Txt v="bodyStrong" lines={1}>
                          {shortFio(a.doctorName)}
                        </Txt>
                        <Txt v="small" lines={1}>
                          {relativeDay(a.date)} · {a.services.map((s) => s.name).join(', ')}
                        </Txt>
                      </View>
                      <Icon name="chevron-forward" size={18} color={t.c.mist} />
                    </Pressable>
                  ))}
                </Card>
              </>
            ) : null}

            {d.waits
              .filter((w) => !(w.status === 'offered' && w.times.length))
              .map((w) => (
                <View key={w.id} style={{ marginTop: 10 }}>
                  <WaitCard w={w} onLeave={() => leave(w)} />
                </View>
              ))}
          </>
        )}
      </Async>
      )}

      {home.data ? (
        <>
          <Section title={guest ? tr('Клиники MyDoc') : tr('Ваша клиника')} action={tr('Все адреса')} onAction={() => router.push('/contacts')} />
          <FadeIn>
            <ClinicCard clinic={home.data.clinic} branch={home.data.branch} onRoute={() => setRouteTo(home.data!)} onAll={() => router.push('/contacts')} />
          </FadeIn>
        </>
      ) : null}

      {toRate ? <ReviewPrompt a={toRate} /> : null}

      {(main.data?.upcoming.length ?? 0) > 0 && conclusions.length ? (
        <>
          <Section title={tr('Заключения врачей')} action={tr('Медкарта')} onAction={() => router.push('/patient/medcard')} />
          <View style={{ gap: 10 }}>
            {conclusions.map((v) => (
              <VisitRow key={`${v.clinicId}:${v.id}`} v={v} owner={session?.name} />
            ))}
          </View>
        </>
      ) : null}

      {(main.data?.upcoming.length ?? 0) > 0 && visited.length ? (
        <>
          <Section title={tr('Мои приёмы')} action={tr('Смотреть все')} onAction={() => router.push({ pathname: '/appointments', params: { scope: 'past' } })} />
          <Card padding={6}>
            {visited.map((a, i) => (
              <Pressable
                key={`${a.clinicId}${a.id}`}
                onPress={() => setOpened(a)}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, opacity: pressed ? 0.7 : 1, borderTopWidth: i ? 1 : 0, borderTopColor: t.c.line })}
              >
                <Avatar name={a.doctorName} photo={a.doctorPhoto} size={42} radius={14} />
                <View style={{ flex: 1 }}>
                  <Txt v="bodyStrong" lines={1}>
                    {shortFio(a.doctorName)}
                  </Txt>
                  <Txt v="small" lines={1}>
                    {relativeDay(a.date)} · {a.services.map((s) => s.name).join(', ')}
                  </Txt>
                </View>
                <Icon name="chevron-forward" size={18} color={t.c.mist} />
              </Pressable>
            ))}
          </Card>
        </>
      ) : null}

      <Gap h={8} />
      <AppointmentSheet a={opened} onClose={() => setOpened(null)} onChanged={() => void main.reload()} />
      <RouteSheet branch={routeTo?.branch ?? null} clinicName={routeTo?.clinic.name} onClose={() => setRouteTo(null)} />
    </Screen>
  );
}

/** News of the patient's clinics and the clinic's own shortcuts, as round-cornered story cards. */
function Stories({ news }: { news: NewsItem[] }) {
  const router = useRouter();
  const t = useTheme();
  const fixed: { key: string; icon: IconName; title: string; tone: [string, string]; onPress: () => void }[] = [
    { key: 'concierge', icon: 'headset-outline', title: tr('Консьерж клиники'), tone: [t.c.primaryTint, t.c.primaryInk], onPress: () => router.push('/patient/chats') },
    { key: 'contacts', icon: 'navigate-outline', title: tr('Адреса и маршрут'), tone: [t.c.emeraldTint, t.c.emeraldInk], onPress: () => router.push('/contacts') },
    { key: 'faq', icon: 'help-buoy-outline', title: tr('Частые вопросы'), tone: [t.c.amberTint, t.c.amberInk], onPress: () => router.push('/faq') },
  ];
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 18, marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 10 }}>
      {news.slice(0, 6).map((n, i) => (
        <Card key={n.id} padding={12} style={{ width: 150, height: 112, justifyContent: 'space-between', backgroundColor: i % 2 ? t.c.coralTint : t.c.primary }} onPress={() => router.push({ pathname: '/notifications', params: { news: n.id } })}>
          <Txt v="small" color={i % 2 ? t.c.coralInk : '#FFFFFFB3'} lines={1}>
            {relativeDay(n.date.slice(0, 10))}
          </Txt>
          <Txt v="label" color={i % 2 ? t.c.coralInk : '#FFFFFF'} lines={3}>
            {n.title}
          </Txt>
        </Card>
      ))}
      {fixed.map((f) => (
        <Card key={f.key} padding={12} style={{ width: 112, height: 112, justifyContent: 'space-between', backgroundColor: f.tone[0] }} onPress={f.onPress}>
          <Icon name={f.icon} size={26} color={f.tone[1]} />
          <Txt v="label" color={f.tone[1]} lines={2}>
            {f.title}
          </Txt>
        </Card>
      ))}
    </ScrollView>
  );
}

function ReviewPrompt({ a }: { a: Appointment }) {
  const router = useRouter();
  const t = useTheme();
  return (
    <Card style={{ marginTop: 14 }}>
      <Txt v="bodyStrong">{tr('Как прошёл приём?')}</Txt>
      <Txt v="caption">
        {shortFio(a.doctorName)}, {relativeDay(a.date).toLowerCase()}
      </Txt>
      <Row gap={6} style={{ marginTop: 10 }}>
        {[1, 2, 3, 4, 5].map((s) => (
          <Pressable
            key={s}
            hitSlop={4}
            onPress={() => router.push({ pathname: '/review', params: { clinicId: a.clinicId, id: String(a.id), doctorName: a.doctorName, date: a.date, rating: String(s) } })}
          >
            <Icon name="star-outline" size={32} color={t.c.amberInk} />
          </Pressable>
        ))}
      </Row>
    </Card>
  );
}
