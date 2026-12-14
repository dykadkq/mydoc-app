import { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import type { ActiveDate, ActiveDatesResponse, DayPulse } from '@/api/types';
import { tr } from '@/i18n';
import { chipDay, dayMonth, duration, longDate, money, plural, shortFio, todayYmd } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { DateJumpSheet, dateStrip, nearestDates } from '@/ui/date-jump';
import { Async, Avatar, Button, Card, Chip, DemoBadge, Empty, IconButton, ProgressBar, Row, Screen, Section, Skeleton, Stat, Txt } from '@/ui/kit';
import { ManagerBar, useManagerClinics } from '@/ui/managerbar';
import { FadeIn } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

const visits = (n: number) => plural(n, tr('приём'), tr('приёма'), tr('приёмов'));

/** "Пульс клиники": the day in numbers, counted from what MyDoc already has. No patient cards, only figures. */
export default function Pulse() {
  const t = useTheme();
  const { api } = useApp();
  const { list, clinic, branchId } = useManagerClinics();
  const [date, setDate] = useState(todayYmd());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [datesCache, setDatesCache] = useState<Record<string, ActiveDate[]>>({});
  const [datesLoading, setDatesLoading] = useState(false);
  const days = useMemo(() => dateStrip(date, 6, 14), [date]);
  const datesKey = `${clinic?.id ?? ''}:${branchId ?? 'all'}`;
  const activeDates = datesCache[datesKey];
  const stripOffset = days.includes(todayYmd()) ? 5 * 66 : Math.max(0, (days.indexOf(date) - 2) * 66);

  const pulse = useLoad<DayPulse | null>(
    async () => (clinic ? api.get<DayPulse>(`/manager/clinics/${clinic.id}/pulse`, { date, branchId }) : null),
    [clinic?.id, branchId, date],
    { focus: true },
  );

  const dayEmpty = !!pulse.data && (pulse.data.counts.total ?? 0) === 0;
  useEffect(() => {
    if (!clinic || datesCache[datesKey] || (!pickerOpen && !dayEmpty)) return;
    let alive = true;
    setDatesLoading(true);
    api
      .get<ActiveDatesResponse>(`/manager/clinics/${clinic.id}/dates`, { branchId })
      .then((res) => {
        if (alive) setDatesCache((prev) => ({ ...prev, [datesKey]: res.dates }));
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setDatesLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [clinic?.id, branchId, datesKey, pickerOpen, dayEmpty, api]);

  const { prev: prevDay, next: nextDay } = useMemo(() => nearestDates(activeDates, date), [activeDates, date]);
  const jumpTo = prevDay ?? nextDay;

  // MyDoc answers one request at a time, so seven days take a while: start on «Неделя» while the owner reads today.
  const ready = !!pulse.data;
  useEffect(() => {
    if (ready && clinic) api.get(`/manager/clinics/${clinic.id}/week`, { branchId }).catch(() => undefined);
  }, [ready, clinic?.id, branchId, api]);

  return (
    <Screen tabs onRefresh={() => void pulse.refresh()} refreshing={pulse.refreshing}>
      <Row style={{ marginTop: 8 }}>
        <Txt v="title" style={{ flex: 1 }}>
          {tr('Пульс клиники')}
        </Txt>
        {clinic?.mode === 'demo' ? <DemoBadge /> : null}
      </Row>
      <Txt v="caption">{clinic?.name ?? tr('Загружаем клиники…')}</Txt>
      {list.data ? <ManagerBar clinics={list.data} clinic={clinic} branchId={branchId} /> : null}

      <Row gap={8} style={{ marginTop: 14 }}>
        <IconButton icon="calendar-outline" label={tr('Выбрать дату')} onPress={() => setPickerOpen(true)} />
        <ScrollView key={days[0]} horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1, marginRight: -20 }} contentContainerStyle={{ paddingRight: 20, gap: 8 }} contentOffset={{ x: stripOffset, y: 0 }}>
          {days.map((d) => {
            const c = chipDay(d);
            return <Chip key={d} label={c.top} sub={c.bottom} selected={d === date} onPress={() => setDate(d)} />;
          })}
        </ScrollView>
      </Row>

      <Async
        state={pulse}
        skeleton={
          <View style={{ gap: 10, marginTop: 16 }}>
            <Skeleton height={150} radius={22} />
            <Skeleton height={100} radius={22} />
          </View>
        }
      >
        {(p) =>
          !p ? null : (
            <>
              <Card style={{ marginTop: 16, backgroundColor: t.c.primary }} padding={18}>
                <Txt v="small" color="#FFFFFFB3">
                  {p.isToday ? tr('Загрузка врачей сегодня') : tr('Загрузка врачей, {0}', longDate(p.date))}
                </Txt>
                <Txt v="display" color="#FFFFFF" style={{ fontSize: 44, lineHeight: 52 }}>{Math.round(p.load * 100)}%</Txt>
                <ProgressBar value={p.load} color="#FFFFFF" trackColor="#FFFFFF40" height={10} animate />
                <Txt v="small" color="#FFFFFFCC" style={{ marginTop: 10 }}>
                  {p.doctors.length ? tr('Занято {0} из {1} рабочего времени', duration(p.doctors.reduce((a, d) => a + d.bookedMin, 0)), duration(p.doctors.reduce((a, d) => a + d.workMin, 0))) : tr('В этот день врачи не принимают')}
                </Txt>
              </Card>

              <Row gap={10} style={{ marginTop: 10 }} align="stretch">
                <Stat icon="wallet-outline" tone="emerald" label={p.isToday ? tr('Ожидаемая выручка') : tr('Выручка по записям')} value={money(p.revenueExpected)} />
                <Stat
                  icon="time-outline"
                  tone="amber"
                  label={p.isToday ? tr('Ещё свободно') : tr('Свободно')}
                  value={p.freeMin ? duration(p.freeMin) : tr('нет окон')}
                  hint={p.extraVisits ? `≈ ${visits(p.extraVisits)}` : undefined}
                />
              </Row>
              {p.nextFree ? (
                <Card tone="amber" style={{ marginTop: 10 }} padding={14}>
                  <Txt v="caption" color={t.c.amberInk}>
                    {tr('Ближайшее окно в {0}, {1}', p.nextFree.time, shortFio(p.nextFree.doctorName))}
                  </Txt>
                </Card>
              ) : null}

              <Row gap={8} style={{ marginTop: 10 }}>
                <Count label={tr('Пришли')} value={p.counts.arrived ?? 0} color={t.c.emeraldInk} />
                <Count label={tr('Впереди')} value={p.counts.upcoming ?? 0} color={t.c.primaryInk} />
                <Count label={tr('Неявки')} value={p.counts.noShow ?? 0} color={t.c.amberInk} />
                <Count label={tr('Отмены')} value={p.counts.cancelled ?? 0} color={t.c.coralInk} />
              </Row>
              {p.waitlist ? (
                <Txt v="small" style={{ marginTop: 10 }}>
                  {tr('В листе ожидания {0}. Если кто-то отменит запись, им сразу придёт предложение.', plural(p.waitlist, tr('пациент'), tr('пациента'), tr('пациентов')))}
                </Txt>
              ) : null}

              <Section title={tr('Врачи')} action={tr('по загрузке')} onAction={() => {}} />
              {p.doctors.length ? (
                <View style={{ gap: 10 }}>
                  {[...p.doctors]
                    .sort((a, b) => b.load - a.load)
                    .map((d, i) => (
                      <FadeIn key={d.id} index={i}>
                      <Card padding={14}>
                        <Row gap={12}>
                          <Avatar name={d.name} photo={d.photo} size={44} radius={15} />
                          <View style={{ flex: 1, gap: 4 }}>
                            <Row>
                              <Txt v="bodyStrong" lines={1} style={{ flex: 1 }}>
                                {shortFio(d.name)}
                              </Txt>
                              <Txt v="bodyStrong" color={d.load > 0.85 ? t.c.coralInk : t.c.primaryInk}>
                                {Math.round(d.load * 100)}%
                              </Txt>
                            </Row>
                            <ProgressBar value={d.load} animate={i < 6} index={i} color={d.load > 0.85 ? t.c.coral : t.c.primary} />
                            <Txt v="small">
                              {visits(d.visits)} · {money(d.revenue)}
                              {d.freeMin ? ` · ${tr('свободно {0}', duration(d.freeMin))}` : ''}
                            </Txt>
                          </View>
                        </Row>
                      </Card>
                      </FadeIn>
                    ))}
                </View>
              ) : (
                <Card>
                  <Empty
                    icon="cafe-outline"
                    title={tr('В этот день никто не принимает.')}
                    action={
                      prevDay
                        ? { title: tr('К последним приёмам ({0})', dayMonth(prevDay.date)), onPress: () => setDate(prevDay.date) }
                        : jumpTo
                          ? { title: tr('К ближайшим приёмам ({0})', dayMonth(jumpTo.date)), onPress: () => setDate(jumpTo.date) }
                          : { title: tr('Выбрать дату'), onPress: () => setPickerOpen(true) }
                    }
                  />
                  {prevDay && nextDay ? (
                    <Button variant="tint" size="sm" title={tr('Ближайший будущий ({0})', dayMonth(nextDay.date))} onPress={() => setDate(nextDay.date)} style={{ marginTop: 8 }} />
                  ) : null}
                  {jumpTo ? (
                    <Button variant="ghost" size="sm" icon="calendar-outline" title={tr('Выбрать другую дату')} onPress={() => setPickerOpen(true)} style={{ marginTop: 4 }} />
                  ) : null}
                </Card>
              )}
            </>
          )
        }
      </Async>
      <DateJumpSheet visible={pickerOpen} onClose={() => setPickerOpen(false)} date={date} onSelect={setDate} activeDates={activeDates} loading={datesLoading} />
    </Screen>
  );
}

function Count({ label, value, color }: { label: string; value: number; color: string }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: t.c.surface, borderRadius: 18, paddingVertical: 12, alignItems: 'center' }}>
      <Txt v="title" color={color} style={{ fontSize: 22 }}>
        {value}
      </Txt>
      <Txt v="small" lines={1}>
        {label}
      </Txt>
    </View>
  );
}
